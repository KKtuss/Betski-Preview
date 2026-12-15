import type { Batch, Wager } from '../types/discovery'
import {
  commitWagerPromotion,
  loadDiscoveryCatalog,
  revertBatchToWager,
  subscribeDiscoveryCatalog,
  updateDiscoveryCatalog
} from './discoveryStore'
import {
  buildFriendBuys,
  consensusYesFromBets,
  formatTimeLeftFromTimestamp,
  promoteWagerToBatch
} from './discoveryMock'
import {
  fillBandToThreshold,
  formatBandLabel,
  getPromotionProgress,
  type PromotionBand
} from '../utils/wagerPromotion'
import { getUserBandStake } from '../utils/wagerFills'
import {
  emitWagerLpOfferNotification,
  emitWagerPromotionNotification
} from '../utils/notificationEmitter'
import { mulberry32 } from '../utils/random'
import { clamp } from '../utils/math'
import { setForceFullCeremony } from '../motion/wagerCeremony'

/** Matches the old Discovery heartbeat so book growth keeps its familiar pace. */
const TICK_MS = 3200
/** Coalesce the promotion sweep that follows a catalog write (e.g. a user fill). */
const CHECK_DEBOUNCE_MS = 120
/**
 * A claimed promotion must land even if the transition that claimed it never
 * reports back — a stuck ceremony would otherwise strand the wager forever.
 */
const COMMIT_WATCHDOG_MS = 8000

export type WagerPromotionEvent = {
  wagerId: string
  wagerName: string
  /** Frozen book so the strip can keep playing after the catalog swap. */
  wager: Wager
  /** The market this wager became. Not in the catalog until the commit lands. */
  batch: Batch
  band: PromotionBand
  bandLabel: string
  openOdds: number
  /** Signed-in user's own stake inside the band. 0 when they have none. */
  userBandStake: number
}

export type WagerPromotionAnnouncement = WagerPromotionEvent & {
  /**
   * Take ownership of the swap so a transition can play first. Returns the
   * callback that lands it; until then the wager stays on screen untouched.
   */
  claim: () => () => void
}

type Listener = (announcement: WagerPromotionAnnouncement) => void

type PromoDevScope = {
  __betskiPromoListeners?: Set<Listener>
  __betskiPromoInFlight?: Set<string>
}

/**
 * Dev HMR can load this module twice — window.__betskiBondWager and the
 * WagerCeremonyProvider then talk to different `listeners` Sets, so bonds
 * commit with no ceremony. Keep one shared Set on window in DEV.
 */
const promoScope = (import.meta.env.DEV ? window : null) as PromoDevScope | null
const listeners: Set<Listener> =
  promoScope?.__betskiPromoListeners ?? new Set<Listener>()
const inFlight: Set<string> =
  promoScope?.__betskiPromoInFlight ?? new Set<string>()
if (promoScope) {
  promoScope.__betskiPromoListeners = listeners
  promoScope.__betskiPromoInFlight = inFlight
}

export const subscribeWagerPromotions = (listener: Listener): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const notifyPromotion = (event: WagerPromotionEvent): void => {
  emitWagerPromotionNotification({
    wagerId: event.wagerId,
    wagerName: event.wagerName,
    newBatchId: event.batch.id,
    bandLabel: event.bandLabel,
    openOdds: event.openOdds
  })
  if (event.userBandStake > 0) {
    emitWagerLpOfferNotification({
      wagerName: event.wagerName,
      newBatchId: event.batch.id,
      bandLabel: event.bandLabel,
      stakeUsd: event.userBandStake
    })
  }
}

/**
 * Offer the promotion around. If a listener claims it the swap waits for them,
 * otherwise it lands right away — nobody is watching, so there is nothing to play.
 */
const announce = (event: WagerPromotionEvent): void => {
  let claimed = false
  let settled = false
  let watchdog = 0

  const finish = () => {
    if (settled) return
    settled = true
    if (watchdog) window.clearTimeout(watchdog)
    inFlight.delete(event.wagerId)
    commitWagerPromotion(event.batch)
    notifyPromotion(event)
  }

  const announcement: WagerPromotionAnnouncement = {
    ...event,
    claim: () => {
      claimed = true
      return finish
    }
  }

  inFlight.add(event.wagerId)
  for (const listener of [...listeners]) listener(announcement)

  if (!claimed) {
    finish()
    return
  }
  watchdog = window.setTimeout(finish, COMMIT_WATCHDOG_MS)
}

/** One tick of organic book growth for a single wager. */
const evolveWager = (wager: Wager, index: number, rng: () => number): Wager => {
  // Personality: 0.45 (sleepy) .. 1.7 (active), stable per wager position.
  const interest = 0.45 + ((index * 911 + 13) % 11) / 10 * 1.25
  const buyChance = 0.16 + interest * 0.18

  let openBets = wager.openBets
  let friendBuys = wager.friendBuys

  if (rng() < buyChance) {
    const total = openBets.reduce((sum, bet) => sum + bet.volume, 0) || 1
    const whale = rng() < 0.08
    const buy = whale
      ? Math.round(220 + rng() * 720) * interest
      : Math.round(8 + rng() * 95) * interest

    if (rng() < 0.7 && openBets.length > 0) {
      // Fill an existing bet, weighted by volume — popular lines attract more.
      const draw = rng() * total
      let acc = 0
      let target = 0
      for (let k = 0; k < openBets.length; k++) {
        acc += openBets[k].volume
        if (draw <= acc) {
          target = k
          break
        }
      }
      openBets = openBets.map((bet, k) =>
        k === target ? { ...bet, volume: Math.round(bet.volume + buy) } : bet
      )
    } else {
      const consensus = consensusYesFromBets(openBets)
      const newOdds = Math.round(clamp(consensus + (rng() - 0.5) * 40, 3, 97))
      const existing = openBets.find((bet) => bet.yesOdds === newOdds)
      openBets = existing
        ? openBets.map((bet) =>
            bet.yesOdds === newOdds ? { ...bet, volume: Math.round(bet.volume + buy) } : bet
          )
        : [...openBets, { yesOdds: newOdds, volume: Math.round(buy) }].sort(
            (a, b) => a.yesOdds - b.yesOdds
          )
    }
  }

  if (rng() < 0.04 * interest) {
    friendBuys = buildFriendBuys(rng, consensusYesFromBets(openBets))
  }

  return {
    ...wager,
    openBets,
    pool: openBets.reduce((sum, bet) => sum + bet.volume, 0),
    friendBuys,
    timeLeftLabel: formatTimeLeftFromTimestamp(wager.resolutionTimestamp)
  }
}

/** Announce every wager whose band has bonded. Does not mutate the catalog. */
const sweepForPromotions = (rng: () => number): void => {
  const ready: WagerPromotionEvent[] = []
  for (const wager of loadDiscoveryCatalog().wagers) {
    if (inFlight.has(wager.id)) continue
    const promo = getPromotionProgress(wager)
    if (!promo.ready) continue
    const batch = promoteWagerToBatch(wager, rng)
    ready.push({
      wagerId: wager.id,
      wagerName: wager.name,
      wager,
      batch,
      band: promo.band,
      bandLabel: formatBandLabel(promo.band),
      openOdds: batch.yesOdds,
      userBandStake: getUserBandStake(wager, promo.band)
    })
  }
  for (const event of ready) announce(event)
}

let checkTimer = 0

/** Re-check after any catalog write, so a user's own fill can bond a wager. */
const scheduleCheck = (): void => {
  if (checkTimer) return
  checkTimer = window.setTimeout(() => {
    checkTimer = 0
    sweepForPromotions(mulberry32(Date.now() >>> 0))
  }, CHECK_DEBOUNCE_MS)
}

const runTick = (): void => {
  if (document.visibilityState === 'hidden') return
  const rng = mulberry32(Date.now() >>> 0)

  updateDiscoveryCatalog((catalog) => ({
    ...catalog,
    wagers: catalog.wagers.map((wager, index) =>
      inFlight.has(wager.id) ? wager : evolveWager(wager, index, rng)
    )
  }))

  sweepForPromotions(rng)
}

let stopCurrent: (() => void) | null = null

/**
 * Wager books grow and bond app-wide, not just while Discovery is mounted —
 * otherwise a wager could never bond under a user who is watching it.
 *
 * Starting again replaces the running engine rather than adding a second one.
 * Two engines would each commit promotions against their own listener set, so a
 * StrictMode remount or a hot reload could silently skip the transition.
 */
export const startWagerPromotionEngine = (): (() => void) => {
  if (typeof window === 'undefined') return () => {}
  stopCurrent?.()

  const interval = window.setInterval(runTick, TICK_MS)
  const unsubscribe = subscribeDiscoveryCatalog(scheduleCheck)

  const stop = () => {
    if (stopCurrent !== stop) return
    stopCurrent = null
    window.clearInterval(interval)
    unsubscribe()
    if (checkTimer) {
      window.clearTimeout(checkTimer)
      checkTimer = 0
    }
  }

  stopCurrent = stop
  return stop
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => stopCurrent?.())
}

/**
 * Dev / debug: bond a wager on demand. Tops its heaviest band up to the
 * threshold and hands it to the normal sweep, so the transition plays exactly
 * as it would organically. Returns the market id, or null if there's no wager.
 */
export const forcePromoteWager = (wagerId: string): string | null => {
  if (import.meta.env.DEV) setForceFullCeremony(true)
  const wager = loadDiscoveryCatalog().wagers.find((entry) => entry.id === wagerId)
  if (!wager) return null

  const ready = fillBandToThreshold(wager)
  updateDiscoveryCatalog((catalog) => ({
    ...catalog,
    wagers: catalog.wagers.map((entry) => (entry.id === ready.id ? ready : entry))
  }))
  sweepForPromotions(mulberry32(Date.now() >>> 0))
  return wagerId
}

/**
 * Dev / debug: turn a promoted market back into its wager book so the bond
 * ceremony can be replayed without a full catalog reset.
 */
export const forceDemoteBatch = (batchId: string): string | null => {
  if (!import.meta.env.DEV) return null
  inFlight.delete(batchId)
  const wager = revertBatchToWager(batchId)
  return wager?.id ?? null
}

/**
 * Dev / debug: bond if it's a wager, demote if it's already a market.
 * Returns `'bonded' | 'reverted' | null`.
 */
export const forceToggleBondMarket = (marketId: string): 'bonded' | 'reverted' | null => {
  if (!import.meta.env.DEV) return null
  const catalog = loadDiscoveryCatalog()
  if (catalog.wagers.some((entry) => entry.id === marketId)) {
    return forcePromoteWager(marketId) ? 'bonded' : null
  }
  if (catalog.batches.some((entry) => entry.id === marketId)) {
    return forceDemoteBatch(marketId) ? 'reverted' : null
  }
  return null
}

if (import.meta.env.DEV) {
  // The store and engine both cache per module instance, so a devtools `import()`
  // gets a different copy than the running app. Hang the trigger off the app's.
  const devScope = window as unknown as Record<string, unknown>
  devScope.__betskiBondWager = forcePromoteWager
  devScope.__betskiUnbondWager = forceDemoteBatch
  devScope.__betskiToggleBond = forceToggleBondMarket
}
