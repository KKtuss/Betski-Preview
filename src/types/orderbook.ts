import type { Trade } from './trading'
import type { MarketHolder } from './holders'
import type { DataPoint } from './chart'

export type OrderbookMode = 'orderbook' | 'long' | 'short' | 'share'

export type TradeAction = 'buy' | 'sell'

export type TradeExecution = {
  side: 'long' | 'short'
  action: TradeAction
  usdAmount: number
  sharesAmount: number
  price: number
}

export type TradeExecutedHandler = (trade: TradeExecution) => void

export type ShareTarget = {
  id: string
  title: string
  kind: 'dm' | 'group'
  avatar?: string
  members?: string[]
}

export interface OrderbookPanelProps {
  activeMode?: OrderbookMode
  onBack?: () => void
  recentTrades?: Trade[]
  holdersYes?: MarketHolder[]
  holdersNo?: MarketHolder[]
  selectedHolderId?: string | null
  onSelectHolder?: (holder: MarketHolder | null) => void
  /** Force the YES/NO holder filter when opening from a notification. */
  focusSide?: 'YES' | 'NO' | null
  /** Holder to pin into the list when it isn't in the seeded rows. */
  pinnedHolder?: MarketHolder | null
  onViewProfile?: (handle: string) => void
  /** MAX (or 1D) price series for the phone holder-row chart preview. */
  chartSeries?: DataPoint[]
  walletBalance?: number
  holdingShares?: number
  /** YES price 0–1, used to mark the current user's holder row. */
  currentPrice?: number
  marketTitle?: string
  /** Side-book / pool depth used for trade price-impact estimates. */
  liquidityUsd?: number
  priceChange24h?: number
  avgEntry?: number
  onTradeExecuted?: TradeExecutedHandler
  shareTargets?: ShareTarget[]
  onShareToChat?: (chatId: string) => void
  compact?: boolean
  /** Skip mount fades when parent MarketSwipeFrame already owns the hop. */
  suppressMountMotion?: boolean
  onToggleSide?: () => void
}

export interface TradingFormProps {
  mode: 'long' | 'short'
  onBack: () => void
  walletBalance: number
  holdingShares: number
  currentPrice: number
  marketTitle?: string
  /** Side-book / pool depth used for trade price-impact estimates. */
  liquidityUsd?: number
  priceChange24h?: number
  avgEntry?: number
  onTradeExecuted?: TradeExecutedHandler
  compact?: boolean
  onToggleSide?: () => void
}
