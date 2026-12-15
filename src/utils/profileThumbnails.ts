import type { SyntheticEvent } from 'react'

export const PROFILE_MARKET_THUMB_FALLBACK = ''

/** No synthetic cover — only a real resolved thumbnail should render. */
export const discoveryStyleThumbnailUrl = (_key: string) => ''

export const onProfileMarketThumbError = (e: SyntheticEvent<HTMLImageElement>) => {
  const img = e.currentTarget
  img.onerror = null
  img.removeAttribute('src')
  img.style.visibility = 'hidden'
}
