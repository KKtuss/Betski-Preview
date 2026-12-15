import type { LooboxPhase } from './types'

export type ScreenLight = 'off' | 'lighting' | 'on'

export function screenLightForPhase(phase: LooboxPhase): ScreenLight {
  if (phase === 'INTRO' || phase === 'IDLE') return 'off'
  if (phase === 'SCREEN_LIGHT_UP') return 'lighting'
  return 'on'
}
