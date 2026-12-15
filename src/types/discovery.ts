import type { DataPoint } from './chart'

export type ViralityMetricKind = 'views' | 'likes' | 'shares' | 'comments'

export type ViralityMetricBounds = {
  start: number
  goal: number
}

/** Frozen contract: start at open, goal to resolve YES. Current is derived live. */
export type ViralityTrack = {
  metrics: ViralityMetricKind[]
  start: number
  goal: number
  /** Per-metric start/goal when the wager scoped specific stats. */
  byMetric?: Partial<Record<ViralityMetricKind, ViralityMetricBounds>>
  /** Percent weights for selected metrics; should sum to 100. Combined score is Σ (base × weight). */
  mix?: Partial<Record<ViralityMetricKind, number>>
}

export type BatchPreviewItem = {
  id: string
  /** Original TikTok / Reels / Shorts URL — used to resolve thumbnails in admin. */
  sourceUrl?: string
  thumbnailUrl: string
  /** First-party mp4 when the preset clip lives in Stems/Videos/<bundle>/. */
  videoUrl?: string
  volume: number
}

export type FriendBuy = {
  handle: string
  avatar: string
  side: 'YES' | 'NO'
  amountUsd: number
  /** Price (in cents) at which the friend bought their side. */
  oddsAt: number
  ago: string
}

/** A stake that sat inside the bonding band, so it can seed the new market. */
export type WagerLpOffer = {
  handle: string
  avatar?: string
  yesOdds: number
  stakeUsd: number
  /** Share of the band's volume, 0-100. */
  sharePct: number
}

/** How a Batch was born out of a Wager: the band that bonded it and who may LP. */
export type WagerPromotion = {
  wagerId: string
  startOdds: number
  endOdds: number
  /** Heaviest line in the band — the market's open price. */
  peakOdds: number
  bandVolume: number
  lpOffers: WagerLpOffer[]
}

export type Batch = {
  id: string
  name: string
  yesOdds: number
  noOdds: number
  resolutionTimestamp: number
  resolutionDateLabel: string
  volume: number
  volume24h: number
  top10WinRate: number
  avgHoldMinutes: number
  holders: number
  chart: DataPoint[]
  previews: BatchPreviewItem[]
  priceChange: number
  timeLeftLabel: string
  friendBuys: FriendBuy[]
  createdAtTimestamp?: number
  virality?: ViralityTrack
  /** Set when this market was promoted out of a wager. */
  promotedFrom?: WagerPromotion
  /** When true, hidden from the discovery page (admin-controlled). */
  hidden?: boolean
}

/**
 * A "Wager" is a fixed-odds bet — but rather than a single price, it has
 * a heatmap of price tiers buyers can take. Each tier is a YES/NO odds
 * pair with its own accumulated volume. The volume distribution across
 * tiers is what creates the heatmap effect: hotter tiers = where the
 * money is sitting. Promotion needs that money *concentrated*: once any
 * 5-odds-wide window holds >= promotionThreshold, the wager becomes a Market
 * (Batch) opening at the heaviest line in that window. See `utils/wagerPromotion`.
 */
/** An open bet sitting at exact odds, waiting to be filled or matched. */
export type OpenBet = {
  /** YES odds in cents (1-99). NO odds = 100 - yesOdds. */
  yesOdds: number
  /** Total volume (USD) placed at this exact odds point. */
  volume: number
}

export type WagerFill = {
  id: string
  handle: string
  avatar?: string
  side: 'YES' | 'NO'
  yesOdds: number
  usdAmount: number
  /** Dollars already matched against the opposite side. Unmatched = usdAmount - matchedUsd. */
  matchedUsd?: number
  /** Opposite fill this stake was matched against, if any. */
  pairedFillId?: string
  timestamp: number
  /** Optional note posted with this buy. */
  thesis?: string
}

export type SelectedLineFill = {
  id: string
  side: 'YES' | 'NO'
  counterpartyName: string
  counterpartyType: 'friend' | 'market' | 'user'
  /** Unmatched dollars still waiting on this fill. */
  availableSize: number
  wageredSize: number
  matchedSize: number
  pairedFillId?: string
  partialFillAllowed: boolean
  yesOdds: number
  noOdds: number
  thesis?: string
}

export type Wager = {
  id: string
  name: string
  question: string
  /** Open bets across the full 1-99 spectrum. Sparse — only populated odds. */
  openBets: OpenBet[]
  pool: number
  promotionThreshold: number
  createdAtTimestamp: number
  resolutionTimestamp: number
  resolutionDateLabel: string
  timeLeftLabel: string
  previews: BatchPreviewItem[]
  friendBuys: FriendBuy[]
  creatorHandle: string
  fills?: WagerFill[]
  virality?: ViralityTrack
  /** When true, hidden from the discovery page (admin-controlled). */
  hidden?: boolean
}

export type WagerSortKey = 'active' | 'promotion' | 'newest' | 'expiring'

export type MarketSortKey = 'trending' | 'expiring' | 'newest'
