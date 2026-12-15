/**
 * Temporary performance A/B flags.
 * Toggle without rebuild: append `?noMedia=1` to the URL (or set VITE_NO_MEDIA=1 at build).
 */
function readNoMediaFlag(): boolean {
  if (import.meta.env.VITE_NO_MEDIA === '1' || import.meta.env.VITE_NO_MEDIA === 'true') {
    return true
  }
  if (typeof window === 'undefined') return false
  try {
    return new URLSearchParams(window.location.search).get('noMedia') === '1'
  } catch {
    return false
  }
}

/** When true: no market iframes / <video> players — static poster placeholders only. */
export const NO_MEDIA = readNoMediaFlag()
