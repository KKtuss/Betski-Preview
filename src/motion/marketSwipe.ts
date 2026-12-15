import type { Transition, Variants } from 'framer-motion'

/** Shared timing for vertical market hops (video + side panels). */
export const MARKET_SWIPE_MS = 520

export const MARKET_SWIPE_TRANSITION: Transition = {
  duration: MARKET_SWIPE_MS / 1000,
  ease: [0.22, 0.9, 0.28, 1]
}

/** Soft crossfade for wager→market promote — opacity only (no travel). */
export const MARKET_FADE_TRANSITION: Transition = {
  duration: 0.48,
  ease: [0.22, 0.9, 0.28, 1]
}

const SWIPE_TRAVEL = '36%'

/**
 * Soft slide-crossfade for the video feed.
 * custom = +1 next (exit up / enter from below), -1 prev (exit down / enter from above).
 * Exit fades fully out + opaque page bg prevents ghost stacks.
 * Avoid z-index on the motion node — it creates a stacking context that can
 * blank cross-origin embeds (TikTok/YouTube) after the hop.
 */
export const marketFeedSwipeVariants: Variants = {
  enter: (dir: number) => ({
    y: dir >= 0 ? SWIPE_TRAVEL : `-${SWIPE_TRAVEL}`,
    opacity: 1
  }),
  center: {
    y: 0,
    opacity: 1
  },
  exit: (dir: number) => ({
    y: dir >= 0 ? `-${SWIPE_TRAVEL}` : SWIPE_TRAVEL,
    opacity: 0
  })
}

/**
 * Side-panel hop — same soft travel + crossfade as the video feed.
 */
export const marketPanelSwipeVariants: Variants = {
  enter: (dir: number) => ({
    y: dir >= 0 ? SWIPE_TRAVEL : `-${SWIPE_TRAVEL}`,
    opacity: 1
  }),
  center: {
    y: 0,
    opacity: 1
  },
  exit: (dir: number) => ({
    y: dir >= 0 ? `-${SWIPE_TRAVEL}` : SWIPE_TRAVEL,
    opacity: 0
  })
}

/** In-place promote: fade only — any x/y/scale reads as panels “sliding”. */
export const marketPanelFadeVariants: Variants = {
  enter: { opacity: 0 },
  center: { opacity: 1 },
  exit: { opacity: 0 }
}
