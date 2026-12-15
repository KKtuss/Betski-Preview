export type WalletProviderId = 'phantom' | 'metamask' | 'betski'

export type SessionUser = {
  address: string
  chain: 'solana' | 'evm'
  provider: WalletProviderId
  handle: string
  displayName: string
  avatar?: string
}

export type DiscoveryTradeIntent = {
  marketId: string
  marketName: string
  side: 'yes' | 'no'
  usdAmount: number
  price: number
  matchFillId?: string
  /** When false, post an unmatched wager instead of auto-filling the book. */
  autoMatch?: boolean
  skipFillSfx?: boolean
}

export type AuthIntent =
  | { kind: 'connect' }
  | { kind: 'profile' }
  | { kind: 'socials'; chatId?: string }
  | { kind: 'create-wager' }
  | { kind: 'trade'; mode?: 'long' | 'short'; marketId?: string }
  | { kind: 'discovery-trade'; payload: DiscoveryTradeIntent }

export type SessionStatus = 'guest' | 'authenticated'

export type SessionState = {
  status: SessionStatus
  sheetOpen: boolean
  connecting: boolean
  error: string | null
  user: SessionUser | null
  intent: AuthIntent | null
}
