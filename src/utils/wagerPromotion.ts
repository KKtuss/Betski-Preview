import type { OpenBet, Wager, WagerFill, WagerLpOffer, WagerPromotion } from '../types/discovery'

/**
 * A wager promotes on *concentrated* liquidity. The threshold has to be met
 * inside a window this many odds wide — money scattered across the whole
 * 1-99 book never bonds a market, because there is no price the book agrees on.
 */
export const PROMOTION_BAND_WIDTH = 5

export type PromotionBand = {
  /** Lowest YES odds in the window. */
  startOdds: number
  /** Highest YES odds in the window. */
  endOdds: number
  /** Volume stacked inside the window — the only volume that counts for promotion. */
  volume: number
  /** Heaviest line in the window. A promoted market opens here. */
  peakOdds: number
}

export type PromotionProgress = {
  band: PromotionBand
  threshold: number
  /** Dollars the band still needs to bond. */
  remaining: number
  pct: number
  ready: boolean
}

const emptyBand = (): PromotionBand => ({
  startOdds: 1,
  endOdds: PROMOTION_BAND_WIDTH,
  volume: 0,
  peakOdds: 50
})

export const isOddsInBand = (band: PromotionBand, yesOdds: number) =>
  yesOdds >= band.startOdds && yesOdds <= band.endOdds

export const formatBandLabel = (band: PromotionBand) => `${band.startOdds}-${band.endOdds}¢`

/** Heaviest window of `PROMOTION_BAND_WIDTH` consecutive odds in the book. */
export const getPromotionBand = (openBets: OpenBet[]): PromotionBand => {
  const bets = openBets.filter((bet) => bet.volume > 0)
  if (bets.length === 0) return emptyBand()

  let best: PromotionBand | null = null
  for (const anchor of bets) {
    for (let offset = 0; offset < PROMOTION_BAND_WIDTH; offset++) {
      const startOdds = anchor.yesOdds - offset
      const endOdds = startOdds + PROMOTION_BAND_WIDTH - 1
      if (startOdds < 1 || endOdds > 99) continue
      const inBand = bets.filter((bet) => bet.yesOdds >= startOdds && bet.yesOdds <= endOdds)
      const volume = inBand.reduce((sum, bet) => sum + bet.volume, 0)
      if (best && volume <= best.volume) continue
      const peak = inBand.reduce((top, bet) => (bet.volume > top.volume ? bet : top), inBand[0])
      best = { startOdds, endOdds, volume, peakOdds: peak.yesOdds }
    }
  }
  return best ?? emptyBand()
}

export const getPromotionProgress = (
  wager: Pick<Wager, 'openBets' | 'promotionThreshold'>
): PromotionProgress => {
  const band = getPromotionBand(wager.openBets)
  const threshold = Math.max(1, Math.round(wager.promotionThreshold))
  return {
    band,
    threshold,
    remaining: Math.max(0, threshold - band.volume),
    pct: Math.min(100, (band.volume / threshold) * 100),
    ready: band.volume >= threshold
  }
}

/** Stakes sitting inside the bonding band — these get offered LP in the new market. */
export const getBandLpFills = (fills: WagerFill[], band: PromotionBand): WagerFill[] =>
  fills.filter((fill) => isOddsInBand(band, fill.yesOdds))

/** One LP offer per backer in the band, sized by their share of the band. */
export const buildLpOffers = (fills: WagerFill[], band: PromotionBand): WagerLpOffer[] => {
  const byHandle = new Map<string, WagerLpOffer>()
  for (const fill of getBandLpFills(fills, band)) {
    const handle = fill.handle.replace(/^@/, '')
    const stakeUsd = Math.round(fill.usdAmount)
    if (stakeUsd <= 0) continue
    const prev = byHandle.get(handle)
    if (!prev) {
      byHandle.set(handle, { handle, avatar: fill.avatar, yesOdds: fill.yesOdds, stakeUsd, sharePct: 0 })
      continue
    }
    // Keep the line they put the most behind as their headline odds.
    if (stakeUsd > prev.stakeUsd) prev.yesOdds = fill.yesOdds
    prev.stakeUsd += stakeUsd
  }

  const total = [...byHandle.values()].reduce((sum, offer) => sum + offer.stakeUsd, 0)
  return [...byHandle.values()]
    .map((offer) => ({
      ...offer,
      sharePct: total > 0 ? (offer.stakeUsd / total) * 100 : 0
    }))
    .sort((a, b) => b.stakeUsd - a.stakeUsd)
}

export const buildWagerPromotion = (
  wager: Pick<Wager, 'id'>,
  band: PromotionBand,
  fills: WagerFill[]
): WagerPromotion => ({
  wagerId: wager.id,
  startOdds: band.startOdds,
  endOdds: band.endOdds,
  peakOdds: band.peakOdds,
  bandVolume: band.volume,
  lpOffers: buildLpOffers(fills, band)
})

/**
 * Dev / admin helper: stack the band's heaviest line high enough to trip the
 * threshold, so a forced promotion still opens at a real price.
 */
export const fillBandToThreshold = (wager: Wager): Wager => {
  const { band, remaining } = getPromotionProgress(wager)
  if (remaining <= 0) return wager
  const hasPeak = wager.openBets.some((bet) => bet.yesOdds === band.peakOdds)
  const openBets = hasPeak
    ? wager.openBets.map((bet) =>
        bet.yesOdds === band.peakOdds ? { ...bet, volume: bet.volume + remaining } : bet
      )
    : [...wager.openBets, { yesOdds: band.peakOdds, volume: remaining }].sort(
        (a, b) => a.yesOdds - b.yesOdds
      )
  return {
    ...wager,
    openBets,
    pool: openBets.reduce((sum, bet) => sum + bet.volume, 0)
  }
}
