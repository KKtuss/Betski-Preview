import { CURRENT_USER_HANDLE } from '../data/appStore'
import { hashMarketId, type Market } from '../data/marketCatalog'
import { loadHoldersNotes } from '../data/holdersNotesStore'
import { buildMarketHolders } from './buildMarketHolders'
import type { HomeArticle } from './homeArticles'

const hashString = (value: string) =>
  value.split('').reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7)

/** Seeded engagement on a thesis the current user posted themselves. */
const seedSelfThesisLikes = (marketId: string, text: string) =>
  8 + (Math.abs(hashString(`${marketId}:${text}`)) % 54)

/** Total likes on this handle's holder theses + home-feed articles. */
export const sumProfileSocialLikes = (
  handle: string,
  markets: Market[],
  articles: HomeArticle[],
  likedHolderIds: Record<string, true> = loadHoldersNotes().liked,
  selfTheses: Record<string, string> = loadHoldersNotes().theses
): number => {
  let total = 0
  const liveMarkets = markets.filter((m) => m.type !== 'legacy')

  for (const market of liveMarkets) {
    const seed = Math.abs(hashMarketId(market.id))
    const sides: Array<{ side: 'YES' | 'NO'; odds: number }> = [
      { side: 'YES', odds: market.yesOdds },
      { side: 'NO', odds: market.noOdds }
    ]
    for (const { side, odds } of sides) {
      const holders = buildMarketHolders(seed, side, odds, 10, 0)
      for (const holder of holders) {
        if (holder.handle !== handle || !holder.thesis) continue
        total += holder.thesisLikes ?? 0
        if (likedHolderIds[holder.id]) total += 1
      }
    }
  }

  if (handle === CURRENT_USER_HANDLE) {
    for (const [marketId, text] of Object.entries(selfTheses)) {
      const trimmed = text.trim()
      if (!trimmed) continue
      total += seedSelfThesisLikes(marketId, trimmed)
    }
  }

  for (const article of articles) {
    if (article.authorHandle === handle) total += article.likes
  }

  return total
}
