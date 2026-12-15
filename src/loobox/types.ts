export const LOOBOX_PHASES = [
  'INTRO',
  'IDLE',
  'SCREEN_LIGHT_UP',
  'TAP_INTERACTION',
  'SHATTERING',
  'PRIZE_REVEAL',
  'RESULT',
  'COLLECTING'
] as const

export type LooboxPhase = (typeof LOOBOX_PHASES)[number]

export const RARITIES = ['COMMON', 'RARE', 'EPIC', 'LEGENDARY'] as const

export type Rarity = (typeof RARITIES)[number]

export type RewardType = 'credits' | 'badge' | 'relic' | 'jackpot'

export type RewardMetadata = {
  title: string
  detail: string
}

export type Reward = {
  id: string
  type: RewardType
  rarity: Rarity
  metadata: RewardMetadata
}

export type Point = {
  x: number
  y: number
}
