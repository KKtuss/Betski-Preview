/** Edge-on start, then a 180° yaw into a front-facing phone. CSS 3D only. */
export const PHONE_INTRO_FROM = 'rotateX(68deg) rotateY(180deg)'
export const PHONE_INTRO_TO = 'rotateX(0deg) rotateY(0deg)'

export function phoneIntroAnimation(durationMs: number): string {
  return `loobox-intro ${Math.max(0, durationMs)}ms cubic-bezier(0.16, 0.84, 0.3, 1) forwards`
}
