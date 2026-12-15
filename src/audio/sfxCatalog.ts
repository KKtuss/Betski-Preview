export type SfxId =
  | 'buy'
  | 'sell'
  | 'amountAdd'
  | 'claimWin'
  | 'claimLoss'
  | 'wagerFilled'
  | 'tpHit'
  | 'betWin'
  | 'betWin2'
  | 'betLoss'
  | 'trackedWalletBuy'
  | 'shill'
  | 'friendRequest'
  | 'friendRequestPop'
  | 'newMessage'
  | 'lootboxCrack1'
  | 'lootboxCrack2'
  | 'lootboxCrack3'
  | 'lootboxCrack4'
  | 'lootboxCrack5'
  | 'lootboxPassive'
  | 'lootboxSplitter2'
  | 'lootboxSplitter2Slow'
  | 'lootboxSplitter3'
  | 'quickBuySlide'
  | 'quickBuySpread'
  | 'statsRolling'
  | 'sliderClick'

export type SfxCategory = 'trading' | 'social' | 'lootbox' | 'interface'

export type SfxMeta = {
  id: SfxId
  label: string
  category: SfxCategory
  usedWhen: string
}

export const DEFAULT_SFX_SRC: Record<SfxId, string> = {
  buy: '/sounds/trading/buy.mp3',
  sell: '/sounds/trading/sell.mp3',
  amountAdd: '/sounds/interface/slider-click.wav',
  claimWin: '/sounds/trading/tp-hit.mp3?v=3',
  claimLoss: '/sounds/trading/bet-loss.mp3',
  wagerFilled: '/sounds/trading/wager-filled.mp3',
  tpHit: '/sounds/trading/tp-hit.mp3?v=3',
  betWin: '/sounds/trading/bet-win.mp3',
  betWin2: '/sounds/trading/bet-win-2.mp3',
  betLoss: '/sounds/trading/bet-loss.mp3',
  trackedWalletBuy: '/sounds/social/tracked-wallet-buy.mp3',
  shill: '/sounds/social/shill.mp3',
  friendRequest: '/sounds/social/friend-request.mp3?v=2',
  friendRequestPop: '/sounds/social/friend-request-pop.mp3?v=8',
  newMessage: '/sounds/social/new-message.mp3?v=2',
  lootboxCrack1: '/sounds/lootbox/crack-1.mp3',
  lootboxCrack2: '/sounds/lootbox/crack-2.mp3',
  lootboxCrack3: '/sounds/lootbox/crack-3.mp3',
  lootboxCrack4: '/sounds/lootbox/crack-4.mp3',
  lootboxCrack5: '/sounds/lootbox/crack-5.mp3',
  lootboxPassive: '/sounds/lootbox/passive.mp3',
  lootboxSplitter2: '/sounds/lootbox/splitter-2.mp3',
  lootboxSplitter2Slow: '/sounds/lootbox/splitter-2-slow.mp3',
  lootboxSplitter3: '/sounds/lootbox/splitter-3.mp3',
  quickBuySlide: '/sounds/interface/quick-buy-slide.mp3',
  quickBuySpread: '/sounds/interface/quick-buy-spread.mp3',
  statsRolling: '/sounds/interface/stats-rolling.mp3',
  sliderClick: '/sounds/interface/slider-click.wav'
}

export const DEFAULT_SFX_VOLUME: Partial<Record<SfxId, number>> = {
  amountAdd: 0.55,
  claimWin: 0.9,
  claimLoss: 0.85,
  lootboxPassive: 0.42,
  statsRolling: 0.7,
  sliderClick: 0.38,
  betWin: 0.85,
  betWin2: 0.85,
  betLoss: 0.85
}

export const SFX_CATALOG: SfxMeta[] = [
  { id: 'buy', label: 'Buy', category: 'trading', usedWhen: 'Quick buy fills (not slide-to-lock)' },
  { id: 'sell', label: 'Sell', category: 'trading', usedWhen: 'Quick sell / close (not slide-to-lock)' },
  { id: 'claimWin', label: 'Claim — won', category: 'trading', usedWhen: 'Tapping the Claim button on a resolved bet with profit' },
  { id: 'claimLoss', label: 'Claim — lost', category: 'trading', usedWhen: 'Tapping the Claim button on a resolved bet at a loss' },
  { id: 'wagerFilled', label: 'Wager filled', category: 'trading', usedWhen: 'Wager fill toast' },
  { id: 'tpHit', label: 'Take-profit hit', category: 'trading', usedWhen: 'Position fully closes in profit' },
  { id: 'betWin', label: 'Bet win', category: 'trading', usedWhen: 'Resolved bet, profit under $50' },
  { id: 'betWin2', label: 'Bet win (big)', category: 'trading', usedWhen: 'Resolved bet, profit $50+' },
  { id: 'betLoss', label: 'Bet loss', category: 'trading', usedWhen: 'Resolved bet at a loss' },
  { id: 'trackedWalletBuy', label: 'Tracked wallet buy', category: 'social', usedWhen: 'Tracked-trades toast' },
  { id: 'shill', label: 'Shill / promotion', category: 'social', usedWhen: 'Wager promotion toast and share' },
  { id: 'friendRequest', label: 'Friend request sent', category: 'social', usedWhen: 'Sending a friend request or following someone' },
  { id: 'friendRequestPop', label: 'Friend request pop', category: 'social', usedWhen: 'Incoming friend request' },
  { id: 'newMessage', label: 'Notification', category: 'social', usedWhen: 'DM, watchlist, and news toasts' },
  { id: 'lootboxCrack1', label: 'Lootbox crack 1', category: 'lootbox', usedWhen: 'Lootbox open sequence' },
  { id: 'lootboxCrack2', label: 'Lootbox crack 2', category: 'lootbox', usedWhen: 'Lootbox open sequence' },
  { id: 'lootboxCrack3', label: 'Lootbox crack 3', category: 'lootbox', usedWhen: 'Lootbox open sequence' },
  { id: 'lootboxCrack4', label: 'Lootbox crack 4', category: 'lootbox', usedWhen: 'Lootbox open sequence' },
  { id: 'lootboxCrack5', label: 'Lootbox crack 5', category: 'lootbox', usedWhen: 'Lootbox open sequence' },
  { id: 'lootboxPassive', label: 'Lootbox bed', category: 'lootbox', usedWhen: 'Loops during lootbox open' },
  { id: 'lootboxSplitter2', label: 'Lootbox splitter 2', category: 'lootbox', usedWhen: '2nd upgrade hit in open sequence' },
  { id: 'lootboxSplitter2Slow', label: 'Lootbox splitter 2 (slow)', category: 'lootbox', usedWhen: 'Unused in-app — available to swap onto another slot' },
  { id: 'lootboxSplitter3', label: 'Lootbox splitter 3', category: 'lootbox', usedWhen: '3rd upgrade hit in open sequence' },
  { id: 'quickBuySlide', label: 'Quick-buy slide', category: 'interface', usedWhen: 'Collection chip flies in' },
  { id: 'quickBuySpread', label: 'Quick-buy spread', category: 'interface', usedWhen: 'Collection overlay opens' },
  { id: 'statsRolling', label: 'Stats rolling', category: 'interface', usedWhen: 'Roulette / hop number reel' },
  { id: 'sliderClick', label: 'Slider click', category: 'interface', usedWhen: 'Each step on amount, odds, mix, and zoom sliders' },
  { id: 'amountAdd', label: 'Amount add', category: 'interface', usedWhen: 'Tapping a quick-buy preset button to add to wager amount' }
]

export const SFX_CATEGORY_LABEL: Record<SfxCategory, string> = {
  trading: 'Trading',
  social: 'Social',
  lootbox: 'Lootbox',
  interface: 'Interface'
}

export const SFX_CATEGORY_ORDER: SfxCategory[] = ['trading', 'social', 'lootbox', 'interface']

export const SFX_IDS = SFX_CATALOG.map((entry) => entry.id)

export const SFX_META_BY_ID: Record<SfxId, SfxMeta> = SFX_CATALOG.reduce(
  (acc, entry) => {
    acc[entry.id] = entry
    return acc
  },
  {} as Record<SfxId, SfxMeta>
)

export const sfxFileName = (id: SfxId): string =>
  (DEFAULT_SFX_SRC[id].split('/').pop() ?? id).split('?')[0]
