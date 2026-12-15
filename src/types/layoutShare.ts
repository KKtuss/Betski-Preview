export type ShareMarketPayload = {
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

export type ShareTradePayload = {
  marketId?: string
  title: string
  side: 'YES' | 'NO'
  /** Contract price, 0–1. Older cards stored cents (> 1.5); the story card normalizes both. */
  entry: number
  exit: number
  pnlUsd: number
  pnlPct: number
  chart: { value: number; timestamp: number }[]
  thumbnailUrls?: string[]
  thumbnailSrc?: string
  thumbnailFallbackSrc?: string
  /** Direct clip when one was already resolved. Page links stay on previewSourceUrl. */
  videoUrl?: string
  previewSourceUrl?: string
  buyMs?: number
  sellMs?: number
  entrySizeUsd?: number
  exitSizeUsd?: number
  xpGained?: number
  traderHandle?: string
  traderAvatar?: string
}

export type PendingShare = {
  key: string
  chatId: string
  market: ShareMarketPayload
}

export type PendingShareText = {
  key: string
  chatId: string
  text: string
}

export type PendingShareTrade = {
  key: string
  chatId: string
  trade: ShareTradePayload
}
