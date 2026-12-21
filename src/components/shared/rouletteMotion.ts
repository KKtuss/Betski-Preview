export type ReelMotion = {
  /** Progress 0–1. Zero slope at both ends, strictly increasing, no overshoot. */
  ease: (t: number) => number
  /** d(ease)/dt in progress-per-unit-time. Zero at both ends. */
  velocity: (t: number) => number
}

/**
 * Accelerate with a cubic, then spend the rest of the spin in a longer
 * power ease-out. The two pieces share a slope at the join so speed never
 * kicks. Peak speed sits early; the destination is approached from rest.
 */
export const createReelMotion = (accelSplit = 0.34, decelPower = 5): ReelMotion => {
  const split = Math.min(0.55, Math.max(0.15, accelSplit))
  const power = Math.min(8, Math.max(2, decelPower))
  const accelEnd = (power * split) / (3 * (1 - split) + power * split)

  const ease = (t: number) => {
    const x = t <= 0 ? 0 : t >= 1 ? 1 : t
    if (x < split) {
      const u = x / split
      return accelEnd * u * u * u
    }
    const u = (x - split) / (1 - split)
    return accelEnd + (1 - accelEnd) * (1 - (1 - u) ** power)
  }

  const velocity = (t: number) => {
    if (t <= 0 || t >= 1) return 0
    if (t < split) {
      const u = t / split
      return (accelEnd * 3 * u * u) / split
    }
    const u = (t - split) / (1 - split)
    return ((1 - accelEnd) * power * (1 - u) ** (power - 1)) / (1 - split)
  }

  return { ease, velocity }
}

/** Vertical blur in px. Scales with row height and how far the reel travels per frame. */
export const reelBlurPx = (rowsPerSec: number, rowH: number, amount: number) => {
  if (amount <= 0 || rowH <= 0 || rowsPerSec <= 0) return 0
  const strength = Math.min(amount, 2.5)
  const cap = rowH * 0.09 * strength
  const perFrame = (rowsPerSec / 60) * rowH
  return Math.min(cap, perFrame * 0.16 * strength)
}
