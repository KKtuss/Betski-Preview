import { isShatterReached } from './CrackProgression'
import type { LooboxConfig } from './LooboxConfig'
import { applyRarityUpgrade } from './RarityProgression'
import { rewardForRarity } from './RewardEngine'
import type { LooboxPhase, Point, Rarity, Reward } from './types'

export type LooboxState = {
  phase: LooboxPhase
  validTaps: number
  crackTaps: number
  impacts: Point[]
  rarity: Rarity
  lastTapUpgraded: boolean
  reward: Reward | null
  rewardLocked: boolean
  collected: boolean
  introEpoch: number
}

export type LooboxEvent =
  | { type: 'INTRO_FINISHED' }
  | { type: 'TAP'; point: Point }
  | { type: 'LIGHT_FINISHED' }
  | { type: 'SHATTER_FINISHED' }
  | { type: 'REVEAL_FINISHED' }
  | { type: 'COLLECT' }
  | { type: 'COLLECT_FINISHED' }
  | { type: 'RESET' }

export function createInitialState(): LooboxState {
  return {
    phase: 'INTRO',
    validTaps: 0,
    crackTaps: 0,
    impacts: [],
    rarity: 'COMMON',
    lastTapUpgraded: false,
    reward: null,
    rewardLocked: false,
    collected: false,
    introEpoch: 0
  }
}

/**
 * INTRO → IDLE → SCREEN_LIGHT_UP → TAP_INTERACTION → SHATTERING
 * → PRIZE_REVEAL → RESULT → COLLECTING → IDLE
 * Ignored events return the same state reference.
 */
export function reduceLoobox(state: LooboxState, event: LooboxEvent, config: LooboxConfig): LooboxState {
  switch (event.type) {
    case 'RESET':
      return { ...createInitialState(), introEpoch: state.introEpoch + 1 }
    case 'INTRO_FINISHED':
      if (state.phase !== 'INTRO') return state
      return { ...state, phase: 'IDLE' }
    case 'LIGHT_FINISHED':
      if (state.phase !== 'SCREEN_LIGHT_UP') return state
      return { ...state, phase: 'TAP_INTERACTION' }
    case 'SHATTER_FINISHED':
      if (state.phase !== 'SHATTERING') return state
      return { ...state, phase: 'PRIZE_REVEAL' }
    case 'REVEAL_FINISHED':
      if (state.phase !== 'PRIZE_REVEAL') return state
      return { ...state, phase: 'RESULT' }
    case 'COLLECT':
      if (state.phase !== 'RESULT' || state.collected) return state
      return { ...state, phase: 'COLLECTING', collected: true }
    case 'COLLECT_FINISHED':
      if (state.phase !== 'COLLECTING') return state
      return { ...createInitialState(), phase: 'IDLE', introEpoch: state.introEpoch }
    case 'TAP': {
      if (state.phase === 'IDLE') {
        return {
          ...state,
          phase: 'SCREEN_LIGHT_UP',
          validTaps: state.validTaps + 1,
          lastTapUpgraded: false
        }
      }
      if (state.phase !== 'TAP_INTERACTION' && state.phase !== 'SCREEN_LIGHT_UP') return state
      const crackTaps = state.crackTaps + 1
      const rarityResult = applyRarityUpgrade(state.rarity, crackTaps, config)
      const done = isShatterReached(crackTaps, config)
      return {
        ...state,
        phase: done ? 'SHATTERING' : state.phase,
        validTaps: state.validTaps + 1,
        crackTaps,
        impacts: [...state.impacts, event.point],
        rarity: rarityResult.rarity,
        lastTapUpgraded: rarityResult.upgraded,
        reward: done ? rewardForRarity(rarityResult.rarity) : state.reward,
        rewardLocked: done
      }
    }
    default:
      return state
  }
}
