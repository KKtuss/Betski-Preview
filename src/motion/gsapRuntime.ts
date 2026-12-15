import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { CustomEase } from 'gsap/CustomEase'

gsap.registerPlugin(useGSAP, CustomEase)

/** Matches `1 - (1 - t) ** 3` used by the old interval tweens. */
export const EASE_POWER3_OUT = 'power3.out'

/** cubic-bezier(0.22, 0.82, 0.28, 1) — ceremony chrome / strip. */
export const EASE_CEREMONY =
  CustomEase.get('betski.ceremony') ?? CustomEase.create('betski.ceremony', '0.22,0.82,0.28,1')

/** cubic-bezier(0.22, 1, 0.36, 1) — hops / heatmap preview. */
export const EASE_HOP =
  CustomEase.get('betski.hop') ?? CustomEase.create('betski.hop', '0.22,1,0.36,1')

/** cubic-bezier(0.22, 0.9, 0.28, 1) — market swipe (kept for shared timing). */
export const EASE_SWIPE =
  CustomEase.get('betski.swipe') ?? CustomEase.create('betski.swipe', '0.22,0.9,0.28,1')

/** cubic-bezier(0.45, 0, 0.2, 1) — collection-fly sink. */
export const EASE_FLY_SINK =
  CustomEase.get('betski.flySink') ?? CustomEase.create('betski.flySink', '0.45,0,0.2,1')

/** PnL digit cliffhanger: `1 - (1 - t) ** 3.4`. */
export const easeCliff = (t: number) => 1 - (1 - t) ** 3.4

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

gsap.defaults({ overwrite: 'auto' })

export { gsap, useGSAP }
