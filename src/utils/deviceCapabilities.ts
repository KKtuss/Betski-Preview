/**
 * Platform limits that change how much media we are allowed to keep alive.
 *
 * iOS Safari caps how many video pipelines can decode at once (roughly a
 * handful, shared across <video> and cross-origin players). Once the cap is
 * hit, extra elements silently show black frames or stall the visible player,
 * so warm-up work has to be budgeted rather than best-effort.
 */

let cachedIsIOS: boolean | null = null

export const isIOS = (): boolean => {
  if (cachedIsIOS != null) return cachedIsIOS
  if (typeof navigator === 'undefined') {
    cachedIsIOS = false
    return cachedIsIOS
  }
  const ua = navigator.userAgent
  // iPadOS 13+ reports a desktop UA string; touch points disambiguate it.
  cachedIsIOS =
    /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1)
  return cachedIsIOS
}

/**
 * How many off-screen players we may warm for adjacent markets. The visible
 * feed already holds up to three embeds, so anything above this competes with
 * the player the user is actually looking at.
 */
export const warmMediaBudget = (): number => (isIOS() ? 0 : 1)
