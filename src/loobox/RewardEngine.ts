import type { Rarity, Reward } from './types'

const REWARDS: Record<Rarity, Reward> = {
  COMMON: {
    id: 'reward-common-credits',
    type: 'credits',
    rarity: 'COMMON',
    metadata: { title: 'Credit chip', detail: '50 credits' }
  },
  RARE: {
    id: 'reward-rare-badge',
    type: 'badge',
    rarity: 'RARE',
    metadata: { title: 'Signal badge', detail: 'Rare mark' }
  },
  EPIC: {
    id: 'reward-epic-relic',
    type: 'relic',
    rarity: 'EPIC',
    metadata: { title: 'Glass relic', detail: 'Epic core' }
  },
  LEGENDARY: {
    id: 'reward-legendary-jackpot',
    type: 'jackpot',
    rarity: 'LEGENDARY',
    metadata: { title: 'Gold core', detail: 'Legendary jackpot' }
  }
}

/** Deterministic mock reward for a locked rarity. Selection stays out of the animation code. */
export function rewardForRarity(rarity: Rarity): Reward {
  return REWARDS[rarity]
}
