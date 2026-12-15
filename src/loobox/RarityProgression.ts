import type { LooboxConfig } from './LooboxConfig'
import { RARITIES, type Rarity } from './types'

export function applyRarityUpgrade(
  current: Rarity,
  crackTapNumber: number,
  config: LooboxConfig
): { rarity: Rarity; upgraded: boolean } {
  if (!config.rarityUpgradeOnCrackTaps.includes(crackTapNumber)) {
    return { rarity: current, upgraded: false }
  }
  const index = RARITIES.indexOf(current)
  const next = RARITIES[index + 1]
  if (!next) return { rarity: current, upgraded: false }
  return { rarity: next, upgraded: true }
}
