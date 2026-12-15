import type { SfxId } from './sfxCatalog'

export type BetResolvedTimeline = {
  sfx: Extract<SfxId, 'betWin' | 'betWin2' | 'betLoss'>
  /** Strong tick onsets in seconds from audio start (roulette steps). */
  ticks: number[]
  /**
   * Four phrase dings (seconds from audio start):
   * 0) last card lands — chart begins (reaches entry by ding 2)
   * 1) entry pin / prices — chart at entry mark
   * 2) exit pin / prices — chart at exit mark
   * 3) exit-potential / meta + PnL lock
   */
  dings: [number, number, number, number]
  /** Digits lock / color reveal — same as dings[3]. */
  landAt: number
  /** Deck punch — lands with the lock ding. */
  stingAt: number
}

/** Measured onsets from /sounds/trading/bet-*.mp3 (Web Audio envelope peaks). */
const BET_WIN: BetResolvedTimeline = {
  sfx: 'betWin',
  ticks: [
    0.075, 0.208, 0.347, 0.453, 0.571, 0.683, 0.805, 0.907, 1.019, 1.136, 1.243,
    1.376, 1.493, 1.589, 1.707, 1.803, 1.893, 2.053, 2.192, 2.293, 2.384, 2.48,
    2.587, 2.725, 2.848
  ],
  // Opening hit → mid accent → late accent → lock
  dings: [0.075, 0.683, 1.493, 2.053],
  landAt: 2.053,
  stingAt: 2.053
}

const BET_WIN2: BetResolvedTimeline = {
  sfx: 'betWin2',
  ticks: [
    0.293, 0.469, 0.576, 0.715, 0.864, 0.997, 1.157, 1.275, 1.365, 1.467, 1.579,
    1.669, 1.813, 1.936, 2.091, 2.789, 2.912, 3.008, 3.109, 3.211, 3.312, 3.403,
    3.509, 3.627, 3.76, 3.925, 4.091, 4.181, 4.288, 4.501
  ],
  dings: [0.469, 1.157, 1.579, 2.789],
  landAt: 2.789,
  stingAt: 2.789
}

const BET_LOSS: BetResolvedTimeline = {
  sfx: 'betLoss',
  ticks: [
    0.325, 0.517, 0.645, 0.8, 0.971, 1.125, 1.328, 1.477, 1.648, 1.739, 1.867,
    1.989, 2.117, 2.267, 2.752
  ],
  dings: [0.517, 1.328, 1.989, 2.752],
  landAt: 2.752,
  stingAt: 2.752
}

export const getBetResolvedTimeline = (pnlUsd?: number): BetResolvedTimeline => {
  if (pnlUsd != null && pnlUsd < 0) return BET_LOSS
  if (pnlUsd != null && pnlUsd >= 50) return BET_WIN2
  return BET_WIN
}

export const spinTicksUntil = (timeline: BetResolvedTimeline): number[] =>
  timeline.ticks.filter((t) => t <= timeline.landAt + 0.001)

/** When the front (last) card finishes rising — aligned to ding 1. */
export const cardsReadyAt = (timeline: BetResolvedTimeline, _deckCount?: number): number =>
  timeline.dings[0]
