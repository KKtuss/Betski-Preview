import type { SfxId } from '../audio/sfxCatalog'

/**
 * The beats of a wager bonding into a market, in order.
 *
 * `clear`    swipe quick-buy away; heatmap grows into the freed space
 * `arm`      out-of-band bars dim; the bonded window stays hot
 * `lock`     the book freezes — no more fills
 * `collapse` bars join onto the peak and clear with the rest of the panel
 * `ignite`   catalog swap; brief hold before chart payoff
 * `payoff`   side panels settle into the live market
 */
export const CEREMONY_PHASES = [
  'clear',
  'arm',
  'lock',
  'collapse',
  'ignite',
  'payoff'
] as const

export type CeremonyPhase = (typeof CEREMONY_PHASES)[number]
export type CeremonyState = 'idle' | CeremonyPhase

/** ~4.1s total — collapse clears bars with the panel; ignite is a short commit. */
export const CEREMONY_PHASE_MS: Record<CeremonyPhase, number> = {
  clear: 480,
  arm: 700,
  lock: 500,
  collapse: 1000,
  /** Hold for peak fade + four-column roll to 0 before chart payoff. */
  ignite: 900,
  payoff: 2400
}

/** Skip bar travel; short fade from frozen heatmap to genesis chart. */
export const CEREMONY_REDUCED_PHASE_MS: Record<CeremonyPhase, number> = {
  clear: 0,
  arm: 0,
  lock: 0,
  collapse: 0,
  ignite: 200,
  payoff: 200
}

/**
 * Dev preview: Windows "Animation effects" maps to prefers-reduced-motion and
 * would otherwise hide the show. Console `__betskiBondWager` turns this on.
 * Flag lives on window in DEV so HMR module splits still agree.
 */
const forceScope = (
  import.meta.env.DEV ? (window as unknown as { __betskiForceFullCeremony?: boolean }) : null
)
let forceFullCeremony = forceScope?.__betskiForceFullCeremony ?? false

export const setForceFullCeremony = (on: boolean): void => {
  forceFullCeremony = on
  if (forceScope) forceScope.__betskiForceFullCeremony = on
}

export const isFullCeremonyForced = (): boolean =>
  forceScope?.__betskiForceFullCeremony ?? forceFullCeremony

/**
 * Where the catalog swap lands. Before this the slot holds the wager heatmap;
 * after it the newborn chart owns the slot.
 */
export const CEREMONY_COMMIT_PHASE: CeremonyPhase = 'ignite'

/** Fired as each phase opens. Silence where a beat reads better dry. */
export const CEREMONY_PHASE_SFX: Partial<Record<CeremonyPhase, SfxId>> = {
  collapse: 'sliderClick',
  ignite: 'quickBuySpread',
  payoff: 'betWin'
}

export const ceremonyPhaseDurations = (reducedMotion: boolean): Record<CeremonyPhase, number> =>
  reducedMotion ? CEREMONY_REDUCED_PHASE_MS : CEREMONY_PHASE_MS

export const ceremonyTotalMs = (reducedMotion: boolean): number =>
  CEREMONY_PHASES.reduce((sum, phase) => sum + ceremonyPhaseDurations(reducedMotion)[phase], 0)

/** Phases at or past `target`, used to drive one-way visual state. */
export const ceremonyAtOrPast = (state: CeremonyState, target: CeremonyPhase): boolean => {
  if (state === 'idle') return false
  return CEREMONY_PHASES.indexOf(state) >= CEREMONY_PHASES.indexOf(target)
}
