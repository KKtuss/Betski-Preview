/**
 * Mock development rules for the Loobox prototype.
 * Tap completion, fracture shape, and rarity upgrades are separate knobs.
 * These are not production odds or an economy.
 */
export type LooboxConfig = {
  introMs: number
  lightUpMs: number
  shatterMs: number
  revealMs: number
  collectMs: number
  /** Crack taps required after the screen is lit. The lighting tap does not count. */
  crackTapsToShatter: number
  /**
   * 1-based crack-tap numbers that raise rarity by one tier.
   * Independent of how many taps are required to shatter.
   */
  rarityUpgradeOnCrackTaps: readonly number[]
  fractureSeed: number
  branchesPerTap: number
  forksPerBranch: number
}

export const DEFAULT_LOOBOX_CONFIG: LooboxConfig = {
  introMs: 1500,
  lightUpMs: 480,
  shatterMs: 980,
  revealMs: 720,
  collectMs: 520,
  crackTapsToShatter: 6,
  rarityUpgradeOnCrackTaps: [2, 4, 6],
  fractureSeed: 42,
  branchesPerTap: 3,
  forksPerBranch: 1
}
