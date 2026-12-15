import type { OpenBet, SelectedLineFill, Wager, WagerFill } from '../types/discovery'
import type { TradeRecord } from '../data/appStore'
import { CURRENT_USER_HANDLE } from '../data/appStore'
import { getHolderThesis } from '../data/holdersNotesStore'
import { isFriendskiHandle, PROFILE_AVATARS } from '../data/profileRegistry'
import { HOLDER_THESES } from './buildMarketHolders'
import { mulberry32 } from './random'
import { isOddsInBand, type PromotionBand } from './wagerPromotion'

const FILL_HANDLES = [
  'moggorrr',
  'MarkDiTob',
  'DeskWhale',
  'ClipQueen',
  'Anonski',
  'CryptoKiwi',
  'NovaTape',
  'ViralVince',
  'ChartChad',
  'LootLord'
]

const seedFillThesis = (id: string): string => {
  const rng = mulberry32(id.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) * 31)
  return HOLDER_THESES[Math.floor(rng() * HOLDER_THESES.length)]
}

const thesisForFill = (fill: WagerFill, wagerId?: string): string | undefined => {
  const handle = fill.handle.replace(/^@/, '')
  if (handle === CURRENT_USER_HANDLE.replace(/^@/, '')) {
    return (wagerId ? getHolderThesis(wagerId) : '') || fill.thesis
  }
  return fill.thesis || seedFillThesis(fill.id)
}

/** Seed plausible fills from aggregated open bets when no ledger exists yet. */
export const synthesizeWagerFills = (wager: Wager): WagerFill[] => {
  const rng = mulberry32(wager.id.split('').reduce((h, c) => h + c.charCodeAt(0), 0))
  const fills: WagerFill[] = []
  let fillIdx = 0
  for (const bet of wager.openBets) {
    // Generate more chunks, ensure we have both YES and NO sides
    const chunks = 3 + Math.floor(rng() * 5)
    let remaining = bet.volume
    let hasYES = false
    let hasNO = false

    for (let i = 0; i < chunks && remaining > 0; i++) {
      const share = i === chunks - 1 ? remaining : Math.round(remaining * (0.1 + rng() * 0.4))
      if (share <= 0) continue
      remaining -= share
      const handle = FILL_HANDLES[Math.floor(rng() * FILL_HANDLES.length)]

      // Ensure we have both sides
      let side: 'YES' | 'NO'
      if (!hasYES) {
        side = 'YES'
        hasYES = true
      } else if (!hasNO) {
        side = 'NO'
        hasNO = true
      } else {
        side = rng() > 0.45 ? 'YES' : 'NO'
      }

      // Calculate fill amount based on odds
      // If betting YES at Y cents, amount is the share
      // If betting NO at Y cents, amount is share * (100 - Y) / Y
      let usdAmount: number
      if (side === 'YES') {
        // Betting YES: amount is the share
        usdAmount = share
      } else {
        // Betting NO: amount is share * (100 - yesOdds) / yesOdds
        usdAmount = Math.round(share * (100 - bet.yesOdds) / bet.yesOdds)
      }

      fills.push({
        id: `${wager.id}-seed-${fillIdx++}`,
        handle,
        avatar: PROFILE_AVATARS[handle],
        side,
        yesOdds: bet.yesOdds,
        usdAmount,
        timestamp: wager.createdAtTimestamp + Math.round(rng() * 72 * 60 * 60 * 1000),
        thesis: seedFillThesis(`${wager.id}-seed-${fillIdx - 1}`)
      })
    }
  }
  return stampSeedMatches(fills.sort((a, b) => b.timestamp - a.timestamp))
}

export const getWagerFills = (wager: Wager, userTrades: TradeRecord[]): WagerFill[] => {
  const merged = mergeWagerLedger(wager, wager.fills)
  if ((wager.fills?.length ?? 0) > 0) return merged
  const seen = new Set(merged.map((f) => f.id))
  const fromUserTrades: WagerFill[] = userTrades
    .filter((t) => t.marketId === wager.id && t.action === 'buy')
    .map((t) => ({
      id: t.id,
      handle: CURRENT_USER_HANDLE,
      avatar: PROFILE_AVATARS[CURRENT_USER_HANDLE],
      side: t.outcome,
      yesOdds: Math.round(t.price * 100),
      usdAmount: Math.round(t.usdAmount),
      matchedUsd: 0,
      timestamp: t.timestamp,
      thesis: getHolderThesis(wager.id) || undefined
    }))

  return [...fromUserTrades.filter((f) => !seen.has(f.id)), ...merged].sort(
    (a, b) => b.timestamp - a.timestamp
  )
}

export const consensusYesFromOpenBets = (bets: OpenBet[]): number => {
  const total = bets.reduce((s, b) => s + b.volume, 0)
  if (total <= 0) return 50
  return Math.round(bets.reduce((s, b) => s + b.yesOdds * b.volume, 0) / total)
}

export const formatFillTime = (timestamp: number) =>
  new Date(timestamp).toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit'
  })

/** Extra to fully lock is at most 10% of the amount you already chose. */
export const FILL_ANY_TOPUP_RATIO = 0.1

export type FillAnyTopUp = {
  amount: number
  remaining: number
  extra: number
}

/** If remaining is just slightly above `amount`, offer a bump to lock the fill. */
export const getFillAnyTopUp = (amount: number, remaining: number): FillAnyTopUp | null => {
  const stake = Math.round(amount)
  const need = Math.round(remaining)
  if (stake <= 0 || need <= 0) return null
  const extra = need - stake
  if (extra <= 0) return null
  if (extra / stake > FILL_ANY_TOPUP_RATIO) return null
  return { amount: stake, remaining: need, extra }
}

export const getSelectedLineFills = (
  wager: Pick<Wager, 'id' | 'friendBuys'>,
  fills: WagerFill[],
  yesOdds: number
): SelectedLineFill[] => {
  const friendHandles = new Set(
    wager.friendBuys.map((buy) => buy.handle.replace(/^@/, ''))
  )

  return fills
    .filter((fill) => fill.yesOdds === yesOdds)
    .map((fill) => {
      const checksum = fill.id.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0)
      const wageredSize = Math.round(fill.usdAmount)
      const matchedSize = Math.min(wageredSize, Math.max(0, Math.round(fill.matchedUsd ?? 0)))
      const handle = fill.handle.replace(/^@/, '')

      return {
        id: fill.id,
        side: fill.side,
        counterpartyName: fill.handle,
        counterpartyType: handle === CURRENT_USER_HANDLE.replace(/^@/, '')
          ? 'user'
          : isFriendskiHandle(handle) || friendHandles.has(handle)
            ? 'friend'
            : 'market',
        availableSize: Math.max(0, wageredSize - matchedSize),
        wageredSize,
        matchedSize,
        pairedFillId: fill.pairedFillId,
        partialFillAllowed: fill.usdAmount >= 25 && checksum % 5 !== 0,
        yesOdds,
        noOdds: 100 - yesOdds,
        thesis: thesisForFill(fill, wager.id)
      }
    })
}

/** Odds for a side at this YES line, in cents. */
export const oddsForSide = (side: 'YES' | 'NO', yesOdds: number) =>
  side === 'YES' ? yesOdds : 100 - yesOdds

/**
 * Stake the opposite side must put up to fully cover `stake` at `oddsCents`.
 * $100 at 20¢ needs $400 at 80¢: 100 * 80 / 20 = 400.
 */
export const coverStake = (stake: number, oddsCents: number) => {
  if (oddsCents <= 0 || oddsCents >= 100) return 0
  return Math.max(0, Math.round((stake * (100 - oddsCents)) / oddsCents))
}

export const fillRemainingUsd = (fill: Pick<WagerFill, 'usdAmount' | 'matchedUsd'>) =>
  Math.max(0, Math.round(fill.usdAmount) - Math.max(0, Math.round(fill.matchedUsd ?? 0)))

/**
 * Pair opposite seed fills at a line.
 * Matched slices are always cover-equivalent at this line's odds (both sides 100%).
 * Leftover size splits off as a new unmatched rest so large books can still gather.
 */
const stampSeedMatches = (fills: WagerFill[]): WagerFill[] => {
  const byId = new Map(fills.map((fill) => [fill.id, { ...fill }]))
  const extras: WagerFill[] = []
  const byLine = new Map<number, WagerFill[]>()
  for (const fill of byId.values()) {
    const line = byLine.get(fill.yesOdds) ?? []
    line.push(fill)
    byLine.set(fill.yesOdds, line)
  }

  for (const [yesOdds, lineFills] of byLine) {
    const noOdds = 100 - yesOdds
    const yesses = lineFills.filter((fill) => fill.side === 'YES').sort((a, b) => b.usdAmount - a.usdAmount)
    const nos = lineFills.filter((fill) => fill.side === 'NO').sort((a, b) => b.usdAmount - a.usdAmount)
    const pairCount = Math.min(yesses.length, nos.length)

    for (let i = 0; i < pairCount; i++) {
      const yes = yesses[i]
      const no = nos[i]
      const yesMatched = Math.min(yes.usdAmount, coverStake(no.usdAmount, noOdds))
      const noMatched = Math.min(no.usdAmount, coverStake(yesMatched, yesOdds))
      if (yesMatched <= 0 || noMatched <= 0) continue

      const leftoverYes = Math.round(yes.usdAmount) - yesMatched
      const leftoverNo = Math.round(no.usdAmount) - noMatched
      if (leftoverYes > 0) {
        extras.push({
          ...yes,
          id: `${yes.id}-rest`,
          usdAmount: leftoverYes,
          matchedUsd: 0,
          pairedFillId: undefined
        })
      }
      if (leftoverNo > 0) {
        extras.push({
          ...no,
          id: `${no.id}-rest`,
          usdAmount: leftoverNo,
          matchedUsd: 0,
          pairedFillId: undefined
        })
      }
      byId.set(yes.id, {
        ...yes,
        usdAmount: yesMatched,
        matchedUsd: yesMatched,
        pairedFillId: no.id
      })
      byId.set(no.id, {
        ...no,
        usdAmount: noMatched,
        matchedUsd: noMatched,
        pairedFillId: yes.id
      })
    }
  }

  return [...byId.values(), ...extras]
}

export type QuickBuyResolution =
  | { kind: 'match'; amount: number; targetId: string }
  | { kind: 'rest'; amount: number }
  | { kind: 'topup'; amount: number; remaining: number; extra: number; targetId: string }

/**
 * Fill-any matching: take the full `amount` against one opposite wager at this
 * line if that book is big enough in dollars *and* can cover you at these odds.
 * Otherwise rest the whole size as a new unmatched wager — never nibble a tiny
 * opposite. $100 YES cannot match an $80 NO; it waits as its own YES.
 */
export const resolveQuickBuy = (args: {
  side: 'YES' | 'NO'
  amount: number
  yesOdds: number
  fills: Array<{
    id: string
    side: 'YES' | 'NO'
    availableSize: number
    counterpartyName?: string
    partialFillAllowed?: boolean
  }>
  selfHandle?: string
}): QuickBuyResolution => {
  const amount = Math.max(0, Math.round(args.amount))
  if (amount <= 0) return { kind: 'rest', amount: 0 }

  const opposite: 'YES' | 'NO' = args.side === 'YES' ? 'NO' : 'YES'
  const oppositeOdds = oddsForSide(opposite, args.yesOdds)
  const yourOdds = oddsForSide(args.side, args.yesOdds)
  const selfHandle = args.selfHandle ?? CURRENT_USER_HANDLE

  const eligible = args.fills
    .filter((fill) => fill.side === opposite && fill.counterpartyName !== selfHandle)
    .map((fill) => {
      const availableSize = Math.max(0, Math.round(fill.availableSize))
      return {
        id: fill.id,
        availableSize,
        toComplete: coverStake(availableSize, oppositeOdds),
        coverNeeded: coverStake(amount, yourOdds),
        partialFillAllowed: fill.partialFillAllowed !== false
      }
    })
    .filter((fill) => {
      // Bigger than the open book (face dollars or cover) → new wager, don't pad it.
      if (amount > fill.availableSize) return false
      if (fill.coverNeeded > fill.availableSize) return false
      if (fill.toComplete < amount) return false
      if (fill.partialFillAllowed || fill.toComplete === amount) return true
      return Boolean(getFillAnyTopUp(amount, fill.toComplete))
    })
    .sort((a, b) => a.toComplete - b.toComplete || a.id.localeCompare(b.id))

  const best = eligible[0]
  if (!best) return { kind: 'rest', amount }

  const topUp = getFillAnyTopUp(amount, best.toComplete)
  if (topUp) {
    return {
      kind: 'topup',
      amount: topUp.amount,
      remaining: topUp.remaining,
      extra: topUp.extra,
      targetId: best.id
    }
  }
  return { kind: 'match', amount, targetId: best.id }
}

export type UserLinePin = {
  yesOdds: number
  side: 'YES' | 'NO'
  usdAmount: number
  matched: boolean
}

export type UserPinCluster = UserLinePin & {
  legs: UserLinePin[]
}

const isSeedFillId = (id: string) => id.includes('-seed-')

/** Current user's posted lines — stored ledger only, never mock book seeds. */
export const getUserLinePins = (wager: Wager): UserLinePin[] => {
  const fills = (wager.fills ?? []).filter(
    (fill) => fill.handle === CURRENT_USER_HANDLE && !isSeedFillId(fill.id)
  )
  const byLine = new Map<string, { yesOdds: number; side: 'YES' | 'NO'; usdAmount: number; matchedUsd: number }>()
  for (const fill of fills) {
    const key = `${fill.yesOdds}:${fill.side}`
    const usd = Math.round(fill.usdAmount)
    const matchedUsd = Math.min(usd, Math.max(0, Math.round(fill.matchedUsd ?? 0)))
    const prev = byLine.get(key)
    if (!prev) {
      byLine.set(key, { yesOdds: fill.yesOdds, side: fill.side, usdAmount: usd, matchedUsd })
      continue
    }
    prev.usdAmount += usd
    prev.matchedUsd += matchedUsd
  }
  return [...byLine.values()].map((pin) => ({
    yesOdds: pin.yesOdds,
    side: pin.side,
    usdAmount: pin.usdAmount,
    matched: pin.usdAmount > 0 && pin.matchedUsd >= pin.usdAmount
  }))
}

/** Current user's dollars sitting inside a bonding band — their LP allocation. */
export const getUserBandStake = (wager: Wager, band: PromotionBand): number =>
  getUserLinePins(wager)
    .filter((pin) => isOddsInBand(band, pin.yesOdds))
    .reduce((sum, pin) => sum + pin.usdAmount, 0)

const PIN_LABEL_GAP_CENTS = 14
const PIN_LABEL_MAX = 2

/** At most two labeled chips; nearby / extra lines fold into the closest chip. */
export const clusterUserLinePins = (pins: UserLinePin[]): UserPinCluster[] => {
  if (pins.length === 0) return []
  const bySize = [...pins].sort((a, b) => b.usdAmount - a.usdAmount || a.yesOdds - b.yesOdds)
  const clusters: UserPinCluster[] = []

  for (const pin of bySize) {
    const nearby = clusters.find((cluster) => Math.abs(cluster.yesOdds - pin.yesOdds) < PIN_LABEL_GAP_CENTS)
    const target =
      nearby ??
      (clusters.length >= PIN_LABEL_MAX
        ? clusters.reduce((best, cluster) =>
            Math.abs(cluster.yesOdds - pin.yesOdds) < Math.abs(best.yesOdds - pin.yesOdds) ? cluster : best
          )
        : null)

    if (target) {
      target.legs.push(pin)
      target.usdAmount += pin.usdAmount
      target.matched = target.matched && pin.matched
      continue
    }

    clusters.push({
      yesOdds: pin.yesOdds,
      side: pin.side,
      usdAmount: pin.usdAmount,
      matched: pin.matched,
      legs: [pin]
    })
  }

  return clusters.sort((a, b) => a.yesOdds - b.yesOdds)
}

/** Discovery / heatmap: honor an explicit match only if it can take this size. */
export const resolveWagerQuickBuyMatch = (
  wager: Wager,
  side: 'YES' | 'NO',
  amount: number,
  yesOdds: number,
  matchFillId?: string
): string | undefined => {
  const fills = mergeWagerLedger(wager, wager.fills)
  const lineFills = getSelectedLineFills(wager, fills, yesOdds)
  const stake = Math.max(0, Math.round(amount))

  if (matchFillId) {
    const target = lineFills.find((fill) => fill.id === matchFillId)
    if (!target || target.side === side) return undefined
    const remaining = Math.max(0, Math.round(target.availableSize))
    const toComplete = coverStake(remaining, oddsForSide(target.side, yesOdds))
    if (stake > toComplete) return undefined
    if (stake < toComplete && target.partialFillAllowed === false && !getFillAnyTopUp(stake, toComplete)) {
      return undefined
    }
    return matchFillId
  }

  const resolved = resolveQuickBuy({ side, amount: stake, yesOdds, fills: lineFills })
  return resolved.kind === 'match' || resolved.kind === 'topup' ? resolved.targetId : undefined
}

/** Seed fills plus later ledger entries. Live user/match state wins; unmatched stored seeds keep stamped pairs. */
export const mergeWagerLedger = (wager: Wager, stored: WagerFill[] | undefined): WagerFill[] => {
  const seed = synthesizeWagerFills(wager)
  if (!stored?.length) return seed

  const storedIds = new Set(stored.map((fill) => fill.id))
  const storedHasSeeds = stored.some((fill) => isSeedFillId(fill.id))
  const byId = new Map<string, WagerFill>()

  // Mock book is frozen once the ledger exists. User volume must not
  // respawn extra seed chunks or resize the ones already on the book.
  for (const fill of seed) {
    if (!storedHasSeeds || storedIds.has(fill.id)) byId.set(fill.id, fill)
  }
  for (const fill of stored) byId.set(fill.id, fill)

  return [...byId.values()].sort((a, b) => b.timestamp - a.timestamp)
}
