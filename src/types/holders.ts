/** A single fill used to pin a holder onto the market chart. */
export type HolderFill = {
  id: string
  kind: 'entry' | 'exit'
  timestampMs: number
  /** Fill price in cents (1–99) on this holder's side. */
  cents: number
  sizeUsd: number
}

/** Ranked market holder for the trades-panel Holders tab. */
export type MarketHolder = {
  id: string
  handle: string
  avatar: string
  side: 'YES' | 'NO'
  /** Mark-to-market position value (USD). */
  holdingsUsd: number
  holdDurationLabel: string
  /** Original buy size (USD). */
  initialSizeUsd: number
  /** Entry price in cents (1–99). */
  entryCents: number
  changePct: number
  changeUsd: number
  isFriendski: boolean
  isYou?: boolean
  thesis?: string
  thesisLikes?: number
  /** Entries / exits to plot when this holder is selected. */
  fills?: HolderFill[]
}

export type HoldersChangeMode = 'pct' | 'usd'
